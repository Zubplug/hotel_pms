'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  Package,
  Truck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import { parseOrderFulfillment } from '@/lib/spa/order-fulfillment';

export interface OnlineAlertItem {
  key: string;
  id: string;
  kind: 'APPOINTMENT' | 'DELIVERY' | 'PICKUP';
  title: string;
  subtitle: string;
  amount: number;
  createdAt: string;
  href: string;
}

const ACK_STORAGE_KEY = 'lodgecore_spa_pos_ack_alerts_v1';
const SEEN_STORAGE_KEY = 'lodgecore_spa_pos_seen_alerts_v1';
const MUTE_STORAGE_KEY = 'lodgecore_spa_pos_alert_muted_v1';

function readIdSet(storageKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(storageKey: string, set: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(set).slice(-500);
    window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

function playAlertChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Gentle boutique two-tone chime (E5 -> G#5)
    const freqs = [659.25, 830.61];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.38);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // ignore autoplay restriction errors
  }
}

function tryDesktopNotification(title: string, body: string) {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  try {
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {
    // ignore in restricted WebView environments
  }
}

export function SpaOnlineAlertBell({
  enabled = true,
  fallbackCount = 0,
}: {
  enabled?: boolean;
  fallbackCount?: number;
}) {
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'ALL' | 'APPOINTMENT' | 'ORDER'>('ALL');
  const [alerts, setAlerts] = useState<OnlineAlertItem[]>([]);
  const [ackIds, setAckIds] = useState<Set<string>>(() => readIdSet(ACK_STORAGE_KEY));
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  });

  const panelRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const pollAlerts = useCallback(async () => {
    if (!enabled) return;
    const res = await provider.spa.getPosWorkspace({}).catch(() => ({ data: null, error: null }));
    const ws = res?.data;
    if (!ws) return;

    const appts = Array.isArray(ws.appointments) ? ws.appointments : [];
    const orders = Array.isArray(ws.recentOrders) ? ws.recentOrders : [];

    const nextItems: OnlineAlertItem[] = [];

    for (const a of appts) {
      const src = String(a?.source || '').toUpperCase();
      const st = String(a?.status || '').toUpperCase();
      if (src !== 'ONLINE' || st === 'CANCELLED' || st === 'NO_SHOW' || st === 'COMPLETED') continue;
      const total = Array.isArray(a.items)
        ? a.items.reduce(
            (s: number, it: any) =>
              s + Number(it?.unitPrice ?? it?.price ?? it?.service?.price ?? 0) + Number(it?.equipmentFee ?? 0),
            0,
          ) + Number(a.deliveryFee ?? 0)
        : 0;
      const svcLabel = Array.isArray(a.items)
        ? a.items.map((it: any) => it?.serviceNameSnapshot || it?.service?.name).filter(Boolean).slice(0, 2).join(', ')
        : 'Online Booking';
      nextItems.push({
        key: `appt:${a.id}`,
        id: String(a.id),
        kind: 'APPOINTMENT',
        title: `${a.customerName || 'Online Guest'} · ${a.appointmentNumber || 'Booking'}`,
        subtitle: svcLabel || 'Online Appointment',
        amount: total,
        createdAt: a.createdAt || a.scheduledStart || new Date().toISOString(),
        href: '/spa-pos/appointments',
      });
    }

    for (const o of orders) {
      const st = String(o?.status || '').toUpperCase();
      if (st === 'VOIDED' || st === 'REFUNDED') continue;
      const f = parseOrderFulfillment(o?.notes, o?.fulfillmentStatus);
      if (!f.isOnlineOrder) continue;
      if (f.status === 'DELIVERED' || f.status === 'PICKED_UP') continue;
      const isDelivery = f.mode === 'DELIVERY';
      nextItems.push({
        key: `order:${o.id}`,
        id: String(o.id),
        kind: isDelivery ? 'DELIVERY' : 'PICKUP',
        title: `${o.displayName || 'Online Customer'} · ${o.orderNumber || 'Order'}`,
        subtitle: isDelivery
          ? f.deliveryAddress
            ? `Delivery: ${f.deliveryAddress}`
            : 'Online Delivery Order'
          : 'Online Pickup Order',
        amount: Number(o.total || 0),
        createdAt: o.createdAt || new Date().toISOString(),
        href: isDelivery ? '/spa-pos/orders?tab=DELIVERY' : '/spa-pos/orders?tab=PICKUP',
      });
    }

    nextItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setAlerts(nextItems);

    const seen = readIdSet(SEEN_STORAGE_KEY);
    if (!initializedRef.current) {
      // First load after mount: record existing items as seen to avoid spamming chime on startup.
      nextItems.forEach((item) => seen.add(item.key));
      saveIdSet(SEEN_STORAGE_KEY, seen);
      initializedRef.current = true;
      return;
    }

    const brandNew = nextItems.filter((item) => !seen.has(item.key));
    if (brandNew.length > 0) {
      brandNew.forEach((item) => seen.add(item.key));
      saveIdSet(SEEN_STORAGE_KEY, seen);

      if (!mutedRef.current) {
        playAlertChime();
      }

      const first = brandNew[0];
      const heading =
        brandNew.length === 1
          ? first.kind === 'APPOINTMENT'
            ? 'New Online Appointment'
            : first.kind === 'DELIVERY'
              ? 'New Online Delivery Order'
              : 'New Online Pickup Order'
          : `${brandNew.length} New Online Alerts`;
      const desc = brandNew.length === 1 ? `${first.title} (${formatNaira(first.amount)})` : 'Tap the bell to view & acknowledge.';

      tryDesktopNotification(heading, desc);
      toast.info(heading, {
        description: desc,
        duration: 8000,
        action: {
          label: 'View',
          onClick: () => router.push(first.href),
        },
      });
    }
  }, [enabled, provider.spa, router]);

  useEffect(() => {
    if (!enabled) return;
    void pollAlerts();
    const timer = window.setInterval(() => {
      void pollAlerts();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [enabled, pollAlerts]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const unackedAlerts = useMemo(() => alerts.filter((a) => !ackIds.has(a.key)), [alerts, ackIds]);
  const filteredAlerts = useMemo(() => {
    const base = unackedAlerts;
    if (tab === 'APPOINTMENT') return base.filter((a) => a.kind === 'APPOINTMENT');
    if (tab === 'ORDER') return base.filter((a) => a.kind === 'DELIVERY' || a.kind === 'PICKUP');
    return base;
  }, [unackedAlerts, tab]);

  const acknowledgeOne = (key: string) => {
    setAckIds((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveIdSet(ACK_STORAGE_KEY, next);
      return next;
    });
  };

  const acknowledgeAll = () => {
    setAckIds((prev) => {
      const next = new Set(prev);
      alerts.forEach((a) => next.add(a.key));
      saveIdSet(ACK_STORAGE_KEY, next);
      return next;
    });
    toast.success('All online alerts acknowledged');
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const badgeCount = unackedAlerts.length > 0 ? unackedAlerts.length : fallbackCount;

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void pollAlerts();
        }}
        aria-label="Online booking & order alerts"
        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
          unackedAlerts.length > 0
            ? 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
            : 'border-white/[0.09] bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white'
        }`}
      >
        <Bell className={`h-4 w-4 ${unackedAlerts.length > 0 ? 'animate-pulse' : ''}`} />
        {badgeCount > 0 && (
          <span
            className={`absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold ${
              unackedAlerts.length > 0 ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'
            }`}
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-[330px] max-w-[92vw] overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b1524] shadow-2xl shadow-black/70 sm:w-[380px]">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#08101c] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white">Online Alerts</span>
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                {unackedAlerts.length} new
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Unmute chime' : 'Mute chime'}
                className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-slate-300 hover:bg-white/10"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-300" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-300" />}
              </button>
              {unackedAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={acknowledgeAll}
                  title="Acknowledge all"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
                >
                  <CheckCheck className="h-3 w-3" />
                  Ack All
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex gap-1 border-b border-white/[0.07] bg-[#08111e] px-3 py-2">
            {(
              [
                { id: 'ALL', label: `All (${unackedAlerts.length})` },
                { id: 'APPOINTMENT', label: `Bookings (${unackedAlerts.filter((a) => a.kind === 'APPOINTMENT').length})` },
                { id: 'ORDER', label: `Orders (${unackedAlerts.filter((a) => a.kind !== 'APPOINTMENT').length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold transition ${
                  tab === t.id
                    ? 'bg-teal-500/20 text-teal-100 ring-1 ring-teal-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Alert List */}
          <div className="max-h-[340px] divide-y divide-white/[0.06] overflow-y-auto">
            {filteredAlerts.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                <CheckCheck className="mx-auto mb-2 h-6 w-6 text-emerald-400/60" />
                <p className="font-medium text-slate-300">You&apos;re all caught up</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  New online bookings &amp; product orders synced to this terminal appear here.
                </p>
              </div>
            ) : (
              filteredAlerts.map((item) => {
                const isAppt = item.kind === 'APPOINTMENT';
                const isDelivery = item.kind === 'DELIVERY';
                return (
                  <div key={item.key} className="space-y-2 p-3.5 transition hover:bg-white/[0.025]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                              isAppt
                                ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                                : isDelivery
                                  ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
                                  : 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                            }`}
                          >
                            {isAppt ? (
                              <CalendarClock className="h-2.5 w-2.5" />
                            ) : isDelivery ? (
                              <Truck className="h-2.5 w-2.5" />
                            ) : (
                              <Package className="h-2.5 w-2.5" />
                            )}
                            {isAppt ? 'Online Booking' : isDelivery ? 'Delivery Order' : 'Pickup Order'}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-white">{item.title}</p>
                        <p className="truncate text-[11px] text-slate-400">{item.subtitle}</p>
                      </div>
                      {item.amount > 0 && (
                        <span className="shrink-0 text-xs font-bold tabular-nums text-[#e5c176]">
                          {formatNaira(item.amount)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          acknowledgeOne(item.key);
                          setOpen(false);
                          router.push(item.href);
                        }}
                        className="inline-flex h-7 flex-1 items-center justify-center rounded-lg bg-teal-500/20 text-[11px] font-semibold text-teal-100 hover:bg-teal-500/30"
                      >
                        Open &amp; Handle
                      </button>
                      <button
                        type="button"
                        onClick={() => acknowledgeOne(item.key)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                      >
                        <Check className="h-3 w-3" />
                        Acknowledge
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Links */}
          <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#08101c] px-4 py-2.5 text-[11px]">
            <Link
              href="/spa-pos/appointments"
              onClick={() => setOpen(false)}
              className="font-semibold text-sky-300 hover:underline"
            >
              Bookings →
            </Link>
            <Link
              href="/spa-pos/orders"
              onClick={() => setOpen(false)}
              className="font-semibold text-emerald-300 hover:underline"
            >
              Orders &amp; Fulfillment →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
