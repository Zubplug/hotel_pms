'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Cake,
  Calendar,
  CalendarPlus,
  Coins,
  Crown,
  Gift,
  Mail,
  MessageCircle,
  Phone,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';
import { SpaQuickBookingModal } from '@/components/spa/SpaQuickBookingModal';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type Customer360Cache = {
  customers: CustomerRow[];
  appointments: any[];
  orders: any[];
  nairaPerPoint: number;
  memberships: any[];
  giftCards: any[];
};

type CustomerRow = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
  isVip?: boolean;
  vipLevel?: string | null;
  notes?: string | null;
  _count?: { spaAppointments?: number };
  spaLoyaltyAccounts?: Array<{
    pointsBalance: number;
    tierName: string;
    lifetimePointsEarned: number;
  }>;
};

type FilterKey = 'ALL' | 'VIP' | 'TODAY' | 'UPCOMING' | 'MEMBERS';
type ProfileTab = 'OVERVIEW' | 'HISTORY' | 'GIFTCARDS' | 'BIRTHDAY';

function getInitials(first?: string, last?: string) {
  return `${(first || '').trim()[0] || ''}${(last || '').trim()[0] || ''}`.toUpperCase() || 'SG';
}

function getBirthdayMeta(dobIso?: string | null): {
  isToday: boolean;
  daysUntil: number | null;
  age: number | null;
  label: string | null;
  fullLabel: string | null;
} {
  if (!dobIso) {
    return { isToday: false, daysUntil: null, age: null, label: null, fullLabel: null };
  }
  const clean = dobIso.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return { isToday: false, daysUntil: null, age: null, label: null, fullLabel: null };
  }
  const [y, m, d] = parts;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let nextUtc = Date.UTC(now.getUTCFullYear(), m - 1, d);
  if (nextUtc < todayUtc) {
    nextUtc = Date.UTC(now.getUTCFullYear() + 1, m - 1, d);
  }
  const daysUntil = Math.round((nextUtc - todayUtc) / 86_400_000);
  const isToday = daysUntil === 0;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) {
    age -= 1;
  }
  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const label = dateObj.toLocaleDateString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fullLabel = dateObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { isToday, daysUntil, age: age >= 0 && age < 130 ? age : null, label, fullLabel };
}

function normalizePhone(raw?: string | null) {
  return (raw || '').replace(/\D/g, '');
}

function toWhatsAppUrl(phone?: string | null) {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  const intl = digits.startsWith('0') && digits.length === 11 ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export function SpaCustomer360View({
  mode = 'POS',
  registerHref = '/spa-pos/register',
  bookHref = '/spa-pos/appointments',
}: {
  mode?: 'POS' | 'ADMIN';
  registerHref?: string;
  bookHref?: string;
}) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [memberships, setMemberships] = useState<any[]>([]);
  const [giftCards, setGiftCards] = useState<any[]>([]);
  const [nairaPerPoint, setNairaPerPoint] = useState<number>(10);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>('OVERVIEW');
  const [registerOpen, setRegisterOpen] = useState(false);
  const [bookingCustomer, setBookingCustomer] = useState<CustomerRow | null>(null);

  const hasData = customers.length > 0;
  useSpaPageLoading(loading && !hasData);

  const loadDirectory = useCallback(
    async (searchTerm = '', silent = false) => {
      const normalizedSearch = searchTerm.trim();
      const cacheKey = `spa_customer360_${mode}_${normalizedSearch.toLowerCase()}`;
      const cached = getSpaViewCache<Customer360Cache>(cacheKey);
      if (cached && !silent) {
        setCustomers(cached.customers);
        setAppointments(cached.appointments);
        setOrders(cached.orders);
        setNairaPerPoint(cached.nairaPerPoint);
        setMemberships(cached.memberships);
        setGiftCards(cached.giftCards);
        setSelectedId((prev) =>
          prev && cached.customers.some((c) => c.id === prev)
            ? prev
            : cached.customers[0]?.id ?? null,
        );
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      try {
        const [guestRes, wsRes, memRes, gcRes] = await Promise.all([
          provider.spa.searchCustomers(normalizedSearch),
          provider.spa.getPosWorkspace({}).catch(() => ({ data: null, error: null })),
          provider.spa.getMemberships({}).catch(() => ({ data: null, error: null })),
          provider.spa.getGiftCards().catch(() => ({ data: null, error: null })),
        ]);
        if (guestRes.error && !silent && !cached) {
          toast.error(guestRes.error);
        }
        const list = Array.isArray(guestRes.data?.customers)
          ? (guestRes.data.customers as CustomerRow[])
          : [];
        setCustomers(list);

        const ws = wsRes?.data ?? {};
        const nextAppointments = Array.isArray(ws.appointments) ? ws.appointments : [];
        const nextOrders = Array.isArray(ws.recentOrders) ? ws.recentOrders : [];
        const nextNairaPerPoint =
          ws.loyaltyProgram?.nairaPerPoint != null
            ? Number(ws.loyaltyProgram.nairaPerPoint) || 10
            : 10;
        setAppointments(nextAppointments);
        setOrders(nextOrders);
        if (ws.loyaltyProgram?.nairaPerPoint != null) {
          setNairaPerPoint(nextNairaPerPoint);
        }

        const memData = memRes?.data ?? {};
        const nextMemberships = Array.isArray(memData.memberships) ? memData.memberships : [];
        setMemberships(nextMemberships);

        const gcData = gcRes?.data;
        const gcList = Array.isArray(gcData)
          ? gcData
          : Array.isArray(gcData?.items)
            ? gcData.items
            : Array.isArray(gcData?.cards)
              ? gcData.cards
              : [];
        setGiftCards(gcList);

        if (!guestRes.error) {
          setSpaViewCache<Customer360Cache>(cacheKey, {
            customers: list,
            appointments: nextAppointments,
            orders: nextOrders,
            nairaPerPoint: nextNairaPerPoint,
            memberships: nextMemberships,
            giftCards: gcList,
          });
        }

        if (list.length > 0) {
          setSelectedId((prev) => (prev && list.some((c) => c.id === prev) ? prev : list[0].id));
        } else {
          setSelectedId(null);
        }
      } finally {
        setLoading(false);
      }
    },
    [mode, provider.spa],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDirectory(query);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, loadDirectory]);

  const membershipByGuestId = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const m of memberships) {
      const gid = m.guestId || m.customerId;
      if (!gid) continue;
      const arr = map.get(gid) ?? [];
      arr.push(m);
      map.set(gid, arr);
    }
    return map;
  }, [memberships]);

  const kpis = useMemo(() => {
    let vipCount = 0;
    let birthdayToday = 0;
    let birthdayMonth = 0;
    let activeMembers = 0;
    for (const c of customers) {
      if (c.isVip) vipCount++;
      const b = getBirthdayMeta(c.dateOfBirth);
      if (b.isToday) birthdayToday++;
      if (b.daysUntil != null && b.daysUntil <= 30) birthdayMonth++;
      const mems = membershipByGuestId.get(c.id) ?? [];
      if (mems.some((m) => ['ACTIVE', 'VALID'].includes(String(m.status || '').toUpperCase()))) {
        activeMembers++;
      }
    }
    return { total: customers.length, vipCount, birthdayToday, birthdayMonth, activeMembers };
  }, [customers, membershipByGuestId]);

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (filter === 'VIP') return Boolean(c.isVip);
      if (filter === 'TODAY') return getBirthdayMeta(c.dateOfBirth).isToday;
      if (filter === 'UPCOMING') {
        const d = getBirthdayMeta(c.dateOfBirth).daysUntil;
        return d != null && d >= 0 && d <= 30;
      }
      if (filter === 'MEMBERS') {
        const mems = membershipByGuestId.get(c.id) ?? [];
        return mems.length > 0;
      }
      return true;
    });
  }, [customers, filter, membershipByGuestId]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) ?? filteredCustomers[0] ?? null,
    [customers, selectedId, filteredCustomers],
  );

  const selectedProfileData = useMemo(() => {
    if (!selectedCustomer) {
      return {
        loyalty: null,
        mems: [] as any[],
        history: [] as Array<{ id: string; kind: 'ORDER' | 'APPT'; title: string; subtitle: string; amount: number; status: string; date: string }>,
        cards: [] as any[],
        birthday: getBirthdayMeta(null),
      };
    }

    const fullName = `${selectedCustomer.firstName} ${selectedCustomer.lastName}`.trim().toLowerCase();
    const phoneDigits = normalizePhone(selectedCustomer.phone);
    const emailLower = (selectedCustomer.email || '').trim().toLowerCase();

    const loyalty = selectedCustomer.spaLoyaltyAccounts?.[0] ?? null;
    const mems = membershipByGuestId.get(selectedCustomer.id) ?? [];

    const matchedAppts = appointments.filter((a) => {
      if (a.guestId && a.guestId === selectedCustomer.id) return true;
      if (phoneDigits && normalizePhone(a.customerPhone) === phoneDigits) return true;
      return String(a.customerName || '').trim().toLowerCase() === fullName;
    });

    const matchedOrders = orders.filter((o) => {
      if (o.guestId && o.guestId === selectedCustomer.id) return true;
      return String(o.displayName || '').trim().toLowerCase() === fullName;
    });

    const history = [
      ...matchedOrders.map((o) => ({
        id: `ord-${o.id}`,
        kind: 'ORDER' as const,
        title: o.orderNumber || 'POS Receipt',
        subtitle: Array.isArray(o.items)
          ? o.items.map((it: any) => it.productName || it.name).filter(Boolean).slice(0, 2).join(', ') || 'Spa Sale'
          : 'Spa Sale',
        amount: Number(o.total || 0),
        status: String(o.paymentStatus || o.status || 'PAID').toUpperCase(),
        date: o.createdAt || new Date().toISOString(),
      })),
      ...matchedAppts.map((a) => ({
        id: `app-${a.id}`,
        kind: 'APPT' as const,
        title: a.appointmentNumber || 'Appointment',
        subtitle: Array.isArray(a.items)
          ? a.items.map((it: any) => it.serviceNameSnapshot || it.service?.name).filter(Boolean).slice(0, 2).join(', ') || 'Treatment'
          : 'Treatment',
        amount: Number(a.totalAmount ?? a.items?.reduce((s: number, it: any) => s + Number(it.unitPrice ?? it.price ?? 0), 0) ?? 0),
        status: String(a.status || 'SCHEDULED').toUpperCase(),
        date: a.scheduledStart || a.createdAt || new Date().toISOString(),
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const cards = giftCards.filter((gc) => {
      const rEmail = String(gc.recipientEmail || '').trim().toLowerCase();
      const bEmail = String(gc.buyerEmail || '').trim().toLowerCase();
      const rPhone = normalizePhone(gc.recipientPhone);
      const bPhone = normalizePhone(gc.buyerPhone);
      const rName = String(gc.recipientName || '').trim().toLowerCase();
      if (emailLower && (rEmail === emailLower || bEmail === emailLower)) return true;
      if (phoneDigits && (rPhone === phoneDigits || bPhone === phoneDigits)) return true;
      if (fullName.length > 3 && rName === fullName) return true;
      return false;
    });

    return {
      loyalty,
      mems,
      history,
      cards,
      birthday: getBirthdayMeta(selectedCustomer.dateOfBirth),
    };
  }, [selectedCustomer, appointments, orders, giftCards, membershipByGuestId]);

  const filterChips: Array<{ id: FilterKey; label: string; count: number }> = [
    { id: 'ALL', label: 'All Clients', count: kpis.total },
    { id: 'VIP', label: 'VIP', count: kpis.vipCount },
    { id: 'TODAY', label: 'Birthdays Today', count: kpis.birthdayToday },
    { id: 'UPCOMING', label: 'Upcoming (30d)', count: kpis.birthdayMonth },
    { id: 'MEMBERS', label: 'Members', count: kpis.activeMembers },
  ];

  const renderProfilePanel = (customer: CustomerRow) => {
    const fullName = `${customer.firstName} ${customer.lastName}`.trim();
    const { loyalty, mems, history, cards, birthday } = selectedProfileData;
    const points = loyalty?.pointsBalance ?? 0;
    const walletValue = points * nairaPerPoint;
    const waUrl = toWhatsAppUrl(customer.phone);

    return (
      <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c1726]">
        {/* Hero Header */}
        <div className="border-b border-white/[0.07] bg-gradient-to-br from-[#0e2230] via-[#0c1726] to-[#0a1a1d] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#d4a853]/35 bg-[#d4a853]/15 text-lg font-bold text-[#e5c176]">
                {getInitials(customer.firstName, customer.lastName)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-lg font-bold text-white">{fullName}</h2>
                  {customer.isVip && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#d4a853]/40 bg-[#d4a853]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#e5c176]">
                      <Crown className="h-3 w-3" /> VIP
                    </span>
                  )}
                  {loyalty?.tierName && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-200">
                      <Award className="h-3 w-3" /> {loyalty.tierName}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  {customer.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3 text-teal-400" /> {customer.phone}
                    </span>
                  )}
                  {customer.email && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <Mail className="h-3 w-3 text-sky-400" /> {customer.email}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-slate-400 hover:text-white lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Birthday Highlight Banner */}
          {birthday.isToday && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#d4a853]/40 bg-[#d4a853]/15 px-3.5 py-2 text-xs font-semibold text-[#f3d99b]">
              <Cake className="h-4 w-4 shrink-0" />
              <span>
                Happy Birthday today! {birthday.age != null ? `Turning ${birthday.age}. ` : ''}
                Automated email &amp; SMS wishes are queued on Cloud.
              </span>
            </div>
          )}

          {/* Quick Actions */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {mode === 'POS' && isDesktopMode && (
              <Link
                href={registerHref}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-3.5 text-xs font-bold text-[#041410] transition hover:brightness-105"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                New Sale
              </Link>
            )}
            <button
              type="button"
              onClick={() => setBookingCustomer(customer)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-teal-400/35 bg-teal-500/15 px-3.5 text-xs font-semibold text-teal-100 hover:bg-teal-500/25"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Book Visit
            </button>
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            )}
            {customer.phone && (
              <a
                href={`tel:${customer.phone}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
              >
                <Phone className="h-3.5 w-3.5" />
                Call
              </a>
            )}
          </div>
        </div>

        {/* 360 Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-white/[0.07] bg-[#08111e] px-4 py-2">
          {(
            [
              { id: 'OVERVIEW', label: 'Wallet & Membership', icon: Coins },
              { id: 'HISTORY', label: `History (${history.length})`, icon: Receipt },
              { id: 'GIFTCARDS', label: `Gift Cards (${cards.length})`, icon: Gift },
              { id: 'BIRTHDAY', label: 'Birthday & Info', icon: Cake },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = profileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setProfileTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-teal-500/20 text-teal-100 ring-1 ring-teal-400/40'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {profileTab === 'OVERVIEW' && (
            <div className="space-y-4">
              {/* Rewards / Coins Wallet */}
              <div className="rounded-2xl border border-[#d4a853]/30 bg-gradient-to-br from-[#d4a853]/15 via-[#131d28] to-[#08111e] p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#e5c176]">
                      Coins &amp; Rewards Wallet
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-white">
                      {points.toLocaleString()} <span className="text-sm font-medium text-slate-400">pts</span>
                    </p>
                    <p className="mt-0.5 text-xs text-emerald-300">
                      Est. value: {formatNaira(walletValue)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#d4a853]/35 bg-[#08111e]/80 px-3 py-1.5 text-right">
                    <p className="text-[10px] uppercase text-slate-400">Tier</p>
                    <p className="text-xs font-bold text-[#e5c176]">{loyalty?.tierName || 'BRONZE'}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-4 border-t border-white/[0.07] pt-3 text-[11px] text-slate-400">
                  <span>Lifetime earned: <strong className="text-white">{(loyalty?.lifetimePointsEarned ?? 0).toLocaleString()} pts</strong></span>
                  <span>Visits: <strong className="text-white">{customer._count?.spaAppointments ?? history.filter((h) => h.kind === 'APPT').length}</strong></span>
                  <span>Gift cards: <strong className="text-white">{cards.length}</strong></span>
                </div>
              </div>

              {/* Active Membership Card */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#08111e] p-4">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-2 text-xs font-bold text-white">
                    <Sparkles className="h-4 w-4 text-teal-400" />
                    Membership Status
                  </p>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      mems.length > 0
                        ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/10 bg-white/[0.04] text-slate-400'
                    }`}
                  >
                    {mems.length > 0 ? `${mems.length} Active` : 'None'}
                  </span>
                </div>
                {mems.length === 0 ? (
                  <p className="mt-2.5 text-xs text-slate-400">
                    No active membership plan linked to this client yet.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {mems.map((m, idx) => (
                      <div
                        key={m.id || idx}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0c1726] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{m.plan?.name || m.planName || 'Membership Plan'}</p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {m.expiresAt ? `Expires ${String(m.expiresAt).slice(0, 10)}` : 'Ongoing'}
                            {m.remainingCredits != null ? ` · ${m.remainingCredits} credits left` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-200">
                          {m.status || 'ACTIVE'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes & Preferences */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#08111e] p-4">
                <p className="text-xs font-bold text-white">Preferences &amp; Allergies</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {customer.notes?.trim() || 'No allergies, therapist preferences, or notes recorded yet.'}
                </p>
              </div>
            </div>
          )}

          {profileTab === 'HISTORY' && (
            <div className="space-y-2">
              {history.length === 0 ? (
                <SpaEmptyState
                  compact
                  icon={Receipt}
                  title="No recent visits or receipts"
                  description="Completed appointments and POS purchases for this client will appear here."
                />
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#08111e] px-3.5 py-3 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          item.kind === 'ORDER'
                            ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-sky-400/30 bg-sky-500/10 text-sky-300'
                        }`}
                      >
                        {item.kind === 'ORDER' ? <Receipt className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{item.title}</p>
                        <p className="truncate text-[11px] text-slate-400">{item.subtitle}</p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {new Date(item.date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold tabular-nums text-[#e5c176]">{formatNaira(item.amount)}</p>
                      <span className="mt-1 inline-flex rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {profileTab === 'GIFTCARDS' && (
            <div className="space-y-2.5">
              {cards.length === 0 ? (
                <SpaEmptyState
                  compact
                  icon={Gift}
                  title="No gift cards linked"
                  description="E-Gift Cards matching this client's email, phone, or name appear here automatically."
                />
              ) : (
                cards.map((gc, idx) => {
                  const balance = Number(gc.remainingBalance ?? gc.balance ?? gc.amount ?? 0);
                  const original = Number(gc.amount ?? balance);
                  return (
                    <div
                      key={gc.id || gc.code || idx}
                      className="rounded-2xl border border-[#d4a853]/35 bg-gradient-to-br from-[#1d2219] via-[#0f1924] to-[#08111e] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-bold tracking-wider text-[#f0d08a]">
                            {gc.code}
                          </span>
                          <p className="mt-1 text-lg font-bold tabular-nums text-white">
                            {formatNaira(balance)} <span className="text-xs font-normal text-slate-400">remaining</span>
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Original value: {formatNaira(original)}
                          </p>
                        </div>
                        <span className="rounded-full border border-teal-400/35 bg-teal-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-teal-200">
                          {gc.status || 'ACTIVE'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {profileTab === 'BIRTHDAY' && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/[0.08] bg-[#08111e] p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Cake className="h-4 w-4 text-[#e5c176]" />
                  <span>Date of Birth &amp; Automated Wishes</span>
                </div>
                {birthday.fullLabel ? (
                  <div className="mt-3 space-y-2 text-xs">
                    <p className="text-base font-bold text-white">{birthday.fullLabel}</p>
                    <p className="text-slate-400">
                      {birthday.age != null ? `Age: ${birthday.age} · ` : ''}
                      {birthday.isToday
                        ? 'Birthday is TODAY 🎉'
                        : birthday.daysUntil != null
                          ? `Next birthday in ${birthday.daysUntil} day${birthday.daysUntil === 1 ? '' : 's'}`
                          : ''}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    No date of birth recorded yet. Capture it during registration to enable automated birthday emails &amp; SMS.
                  </p>
                )}

                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      customer.email && customer.dateOfBirth
                        ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-white/10 bg-white/[0.03] text-slate-400'
                    }`}
                  >
                    <p className="font-semibold">Birthday Email</p>
                    <p className="mt-0.5 text-[11px] opacity-85">
                      {customer.email && customer.dateOfBirth
                        ? `Ready → ${customer.email}`
                        : !customer.dateOfBirth
                          ? 'Needs date of birth'
                          : 'Needs email address'}
                    </p>
                  </div>
                  <div
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      customer.phone && customer.dateOfBirth
                        ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-white/10 bg-white/[0.03] text-slate-400'
                    }`}
                  >
                    <p className="font-semibold">Birthday SMS</p>
                    <p className="mt-0.5 text-[11px] opacity-85">
                      {customer.phone && customer.dateOfBirth
                        ? `Ready → ${customer.phone}`
                        : !customer.dateOfBirth
                          ? 'Needs date of birth'
                          : 'Needs phone number'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow={mode === 'POS' ? 'Offline Client 360' : 'Customer Directory'}
        title="Clients & Rewards"
        description="View full client profiles, birthdays, memberships, gift cards, loyalty wallets, and visit history."
        actions={
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-4 text-xs font-bold text-[#041410] shadow-lg shadow-emerald-500/20 transition hover:brightness-105"
          >
            <UserPlus className="h-4 w-4" />
            <span>Register Client</span>
          </button>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard label="Total Clients" value={kpis.total} icon={Users} tone="neutral" />
        <SpaKpiCard label="VIP Clients" value={kpis.vipCount} icon={Crown} tone="gold" />
        <SpaKpiCard
          label="Birthdays (30d)"
          value={kpis.birthdayMonth}
          sublabel={kpis.birthdayToday > 0 ? `${kpis.birthdayToday} today 🎉` : 'Automated greetings'}
          icon={Cake}
          tone="sky"
        />
        <SpaKpiCard label="Active Members" value={kpis.activeMembers} icon={Sparkles} tone="teal" />
      </div>

      {/* Search + Smart Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#0c1726] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clients by name, phone, or email…"
            className="h-10 w-full rounded-xl border border-white/10 bg-[#060d17] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none sm:text-[13px]"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? 'border-teal-400/50 bg-teal-500/20 text-teal-100'
                    : 'border-white/10 bg-[#060d17] text-slate-400 hover:text-white'
                }`}
              >
                <span>{chip.label}</span>
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px]">{chip.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Master-Detail Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,380px)_1fr]">
        {/* Client List */}
        <div className="space-y-2 lg:max-h-[680px] lg:overflow-y-auto lg:pr-1">
          {loading && !hasData ? (
            <SpaContentSkeleton variant="table" rows={5} />
          ) : filteredCustomers.length === 0 ? (
            <SpaEmptyState
              compact
              icon={Users}
              title="No matching clients"
              description={isDesktopMode ? 'Register a walk-in client offline — their profile syncs automatically.' : 'Try another search or register a new client.'}
            />
          ) : (
            filteredCustomers.map((c) => {
              const name = `${c.firstName} ${c.lastName}`.trim();
              const loyalty = c.spaLoyaltyAccounts?.[0];
              const b = getBirthdayMeta(c.dateOfBirth);
              const active = selectedCustomer?.id === c.id;
              const memCount = (membershipByGuestId.get(c.id) ?? []).length;

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(c.id);
                    setProfileTab('OVERVIEW');
                    setMobileDetailOpen(true);
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                    active
                      ? 'border-teal-400/60 bg-teal-500/10 shadow-[0_0_0_1px_rgba(45,212,191,0.18)]'
                      : 'border-white/[0.07] bg-[#0c1726] hover:border-white/20 hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#060d17] text-xs font-bold text-[#e5c176]">
                    {getInitials(c.firstName, c.lastName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-white sm:text-[13px]">{name}</span>
                      {c.isVip && <Crown className="h-3.5 w-3.5 shrink-0 text-[#e5c176]" />}
                      {b.isToday && (
                        <span className="rounded-full bg-[#d4a853]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#f5da9a]">
                          🎂 Today
                        </span>
                      )}
                      {!b.isToday && b.daysUntil != null && b.daysUntil <= 30 && (
                        <span className="rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200">
                          🎂 {b.label}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {c.phone || c.email || 'No contact info'}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-semibold text-teal-200">
                        {(loyalty?.pointsBalance ?? 0).toLocaleString()} pts
                      </span>
                      {memCount > 0 && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-200">
                          Member
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Desktop Detail Panel */}
        <div className="hidden lg:block lg:min-h-[600px]">
          {selectedCustomer ? (
            renderProfilePanel(selectedCustomer)
          ) : (
            <div className="flex h-full min-h-[420px] items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#0c1726]/40 p-10">
              <SpaEmptyState compact icon={Users} title="Select a client to view their 360 profile" />
            </div>
          )}
        </div>
      </div>

      {/* Mobile Slide-Over Detail */}
      {mobileDetailOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/80 p-3 backdrop-blur-sm lg:hidden">
          <div className="mx-auto h-full max-w-lg">{renderProfilePanel(selectedCustomer)}</div>
        </div>
      )}

      <PosWalkInGuestModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onCreated={() => {
          void loadDirectory(query);
        }}
      />
      <SpaQuickBookingModal
        open={Boolean(bookingCustomer)}
        onClose={() => setBookingCustomer(null)}
        onBooked={() => {
          setBookingCustomer(null);
          void loadDirectory(query);
        }}
        initialSource={mode === 'POS' ? 'WALK_IN' : 'FRONT_DESK'}
        canAccessPos={mode === 'POS' && isDesktopMode}
        initialCustomer={
          bookingCustomer
            ? {
                guestId: bookingCustomer.id,
                name: `${bookingCustomer.firstName} ${bookingCustomer.lastName}`.trim(),
                phone: bookingCustomer.phone ?? null,
                email: bookingCustomer.email ?? null,
              }
            : null
        }
      />
    </div>
  );
}
