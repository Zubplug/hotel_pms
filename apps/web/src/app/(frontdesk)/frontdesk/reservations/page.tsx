'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { Search, User, LogIn, ArrowRight, ArrowLeft, CheckCircle2, AlertCircle, Clock3, UserPlus, CreditCard, CalendarCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { format } from 'date-fns';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskPanel,
  FrontDeskStatusBadge,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';

interface Reservation {
  id: string;
  confirmationNumber: string;
  status: string;
  checkIn: string;
  checkOut: string;
  createdAt?: string;
  updatedAt?: string;
  primaryGuest: { firstName: string; lastName: string; phone?: string };
  reservationRooms: Array<{ room?: { number: string; status: string } | null; roomType?: { name: string } | null; }>;
  folio?: { balance: number };
}

const FRONT_DESK_RESERVATION_STATUSES = new Set(['INQUIRY', 'PENDING', 'RESERVED', 'CONFIRMED', 'CHECKED_IN', 'NO_SHOW']);
const FRONT_DESK_QUERY_STATUSES = 'PENDING,INQUIRY,CONFIRMED,CHECKED_IN,NO_SHOW';

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount);
};

export default function FrontDeskReservationsPage() {
  const { propertyId } = useProperty();
  const router = useRouter();
  const { provider, isOnline, isDesktopMode } = useLodgeCoreProvider();
  const offlineBrowserBlocked = !isDesktopMode && !isOnline;
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchParams = useSearchParams();
  const filterParam = searchParams.get('filter');
  const [activeFilter, setActiveFilter] = useState(filterParam || 'ALL');

  React.useEffect(() => {
    if (filterParam) setActiveFilter(filterParam);
  }, [filterParam]);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data: outboxData } = useQuery({
    queryKey: ['frontdesk', 'outboxEvents'],
    queryFn: async () => {
      if (provider.system?.getOutboxEvents) {
        return provider.system.getOutboxEvents();
      }
      return { success: false, data: [] };
    },
    refetchInterval: 5000,
  });

  const { data: dashboardData } = useQuery({
    queryKey: ['frontdesk', 'dashboard', propertyId],
    queryFn: () => provider.dashboard.get(propertyId),
    enabled: Boolean(propertyId),
    staleTime: 60_000,
  });
  const activeBusinessDateKey = (() => {
    const raw = (dashboardData as any)?.data?.businessDate || (dashboardData as any)?.businessDate;
    return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : format(new Date(), 'yyyy-MM-dd');
  })();

  const { data, isLoading } = useQuery({
    queryKey: ['frontdesk', 'reservations', propertyId, { search: debouncedSearch }],
    enabled: Boolean(propertyId),
    queryFn: async () => {
      const params: Record<string, string> = {
        page: '1',
        pageSize: '250',
        status: FRONT_DESK_QUERY_STATUSES,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
      };
      return await provider.reservations.list(propertyId, params);
    },
  });


  const rawData = data as { data?: Reservation[] } | Reservation[] | undefined;
  const reservations: Reservation[] = Array.isArray(rawData) ? rawData : (rawData?.data ?? []);

  // Keep this operational list focused on reservations front desk can act on.
  // Both providers may return complete history, so apply the same status rule
  // here to prevent cancelled and checked-out records from appearing online or
  // offline.
  const visibleReservations = reservations
    .filter(res => FRONT_DESK_RESERVATION_STATUSES.has(res.status))
    .sort((a, b) => {
      const timestamp = (reservation: Reservation) =>
        new Date(reservation.updatedAt || reservation.createdAt || reservation.checkIn).getTime() || 0;
      return timestamp(b) - timestamp(a);
    });
  const filteredReservations = visibleReservations.filter(res => {
    if (activeFilter === 'GUEST_CREDITS') return false;
    if (activeFilter === 'CONFIRMED') return res.status === 'CONFIRMED';
    if (activeFilter === 'PENDING') return res.status === 'PENDING' || res.status === 'INQUIRY';
    if (activeFilter === 'ARRIVALS') return res.status === 'CONFIRMED' || res.status === 'PENDING' || res.status === 'INQUIRY';
    if (activeFilter === 'IN_HOUSE') return res.status === 'CHECKED_IN';
    if (activeFilter === 'DEPARTURES') {
      return res.status === 'CHECKED_IN' && res.checkOut.startsWith(activeBusinessDateKey);
    }
    if (activeFilter === 'UNPAID') {
      return (res.folio?.balance || 0) > 0;
    }
    if (activeFilter === 'NO_SHOW') {
      return res.status === 'NO_SHOW';
    }
    return true;
  });

  const confirmedCount = visibleReservations.filter(res => res.status === 'CONFIRMED').length;
  const pendingCount = visibleReservations.filter(res => res.status === 'PENDING' || res.status === 'INQUIRY').length;
  const inHouseCount = visibleReservations.filter(res => res.status === 'CHECKED_IN').length;
  const noShowCount = visibleReservations.filter(res => res.status === 'NO_SHOW').length;
  const unpaidCount = visibleReservations.filter(res => Number(res.folio?.balance || 0) > 0).length;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] pb-24">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Relationship Desk"
          title="Reservation Command Center"
          description="Find, filter, and move every guest stay forward from one calm workspace."
          pulseTone="emerald"
          statusBadge="Live search active"
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => goBack(router, '/frontdesk')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white"
                aria-label="Back to previous screen"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <Button
                onClick={() => router.push('/frontdesk/reservations/walk-in')}
                disabled={offlineBrowserBlocked}
                title={offlineBrowserBlocked ? 'Internet Required' : ''}
                className="h-10 rounded-xl bg-emerald-600 px-5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-500 shadow-lg shadow-emerald-950/50 disabled:opacity-50"
              >
                <UserPlus className="mr-2 h-4 w-4" /> Walk-In
              </Button>
              <Button
                onClick={() => router.push('/frontdesk/reservations/new')}
                disabled={offlineBrowserBlocked}
                title={offlineBrowserBlocked ? 'Internet Required' : ''}
                className="h-10 rounded-xl border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-5 text-xs sm:text-sm font-bold text-[#F6DFB0] hover:bg-[#E5C17B]/20 disabled:opacity-50"
              >
                New Reservation
              </Button>
              <Button
                onClick={() => router.push('/frontdesk/reservations/new?mode=party')}
                disabled={offlineBrowserBlocked}
                title={offlineBrowserBlocked ? 'Internet Required' : 'Create separate reservations linked to one payer folio'}
                className="h-10 rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-5 text-xs font-bold text-cyan-100 hover:bg-cyan-300/20 disabled:opacity-50"
              >
                <Users className="mr-2 h-4 w-4" /> Payer-led party
              </Button>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <FrontDeskMetricTile icon={<CalendarCheck className="h-4 w-4" />} label="Confirmed" value={confirmedCount} tone="indigo" />
          <FrontDeskMetricTile icon={<Clock3 className="h-4 w-4" />} label="Pending" value={pendingCount} tone={pendingCount > 0 ? 'amber' : 'indigo'} />
          <FrontDeskMetricTile icon={<LogIn className="h-4 w-4" />} label="In-house" value={inHouseCount} tone="cyan" />
          <FrontDeskMetricTile icon={<AlertCircle className="h-4 w-4" />} label="No-show" value={noShowCount} tone={noShowCount > 0 ? 'amber' : 'indigo'} />
          <FrontDeskMetricTile icon={<CreditCard className="h-4 w-4" />} label="Needs payment" value={unpaidCount} tone={unpaidCount > 0 ? 'amber' : 'emerald'} />
        </div>

        {/* Search Bar & Workstation Filters */}
        <FrontDeskPanel tone="indigo" bodyClassName="p-4 sm:p-5 space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by guest name, phone, or confirmation number..."
              className="w-full rounded-xl border border-white/[0.1] bg-[#09090B] pl-12 pr-4 py-3.5 text-sm sm:text-base font-medium text-[#F8F6F0] placeholder:text-zinc-500 outline-none transition-all focus:border-[#E5C17B]/55 focus:ring-2 focus:ring-[#E5C17B]/20"
              autoFocus
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'ALL', label: 'All Records' },
              { id: 'CONFIRMED', label: 'Confirmed', icon: CalendarCheck },
              { id: 'PENDING', label: 'Pending', icon: Clock3 },
              { id: 'ARRIVALS', label: 'Arrivals' },
              { id: 'IN_HOUSE', label: 'In-House' },
              { id: 'DEPARTURES', label: 'Departures' },
              { id: 'NO_SHOW', label: 'No-shows', icon: AlertCircle },
              { id: 'UNPAID', label: 'Unpaid Balance', icon: CreditCard },
            ].map(filter => (
              <button
                type="button"
                key={filter.id}
                onClick={() => setActiveFilter(filter.id)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 border ${
                  activeFilter === filter.id
                    ? 'border-[#E5C17B]/45 bg-[#E5C17B]/15 text-[#F6DFB0] shadow-sm'
                    : 'border-white/[0.08] bg-[#09090B]/85 text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                }`}
              >
                {filter.icon && <filter.icon className="w-3.5 h-3.5" />}
                {filter.label}
              </button>
            ))}
          </div>
        </FrontDeskPanel>

        {/* Results Grid */}
        {isLoading ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-white/10 border-t-[#E5C17B] rounded-full animate-spin" />
          </div>
        ) : filteredReservations.length === 0 ? (
          <FrontDeskEmptyState
            icon={<User className="w-7 h-7 text-slate-400" />}
            title="No guests found"
            description="Try adjusting your search query or workstation filter."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {filteredReservations.map((res) => {
              const room = res.reservationRooms?.[0];
              const balance = res.folio?.balance || 0;
              const isUnpaid = balance > 0;
              const arrivalOverdue = res.status === 'CONFIRMED' && isArrivalOverdue(res);

              return (
                <Link href={`/frontdesk/reservations/detail?id=${res.id}`} key={res.id}>
                  <div className="group bg-[#111216] rounded-2xl p-5 border border-white/[0.08] hover:border-[#E5C17B]/40 hover:bg-[#15171F] transition-all cursor-pointer relative overflow-hidden flex flex-col h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_18px_40px_rgba(0,0,0,0.45)]">
                    {/* Status Indicator Bar */}
                    <div className={`absolute top-0 left-0 w-full h-1 ${
                      res.status === 'CHECKED_IN' ? 'bg-cyan-400' :
                      arrivalOverdue ? 'bg-rose-500' :
                      res.status === 'CONFIRMED' ? 'bg-emerald-400' :
                      res.status === 'PENDING' ? 'bg-amber-400' :
                      res.status === 'NO_SHOW' ? 'bg-amber-400' :
                      res.status === 'CANCELLED' ? 'bg-rose-500' : 'bg-slate-600'
                    }`} />

                    <div className="flex justify-between items-start gap-3 mb-4 pt-1">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[#E5C17B]/12 border border-[#E5C17B]/30 flex items-center justify-center font-bold text-[#F3DDA8] text-sm shrink-0">
                          {res.primaryGuest?.firstName?.[0]}{res.primaryGuest?.lastName?.[0]}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-white truncate">{res.primaryGuest.firstName} {res.primaryGuest.lastName}</h3>
                          <p className="text-xs font-mono text-slate-400 truncate">{res.confirmationNumber}</p>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-[#E5C17B] transition-all transform group-hover:translate-x-1 shrink-0 mt-1" />
                    </div>

                    <div className="grid grid-cols-2 gap-3 mb-4 rounded-xl bg-[#09090B] border border-white/[0.06] p-3">
                      <div>
                        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Check-In</p>
                        <p className="font-semibold text-slate-200 text-xs sm:text-sm mt-0.5">{format(new Date(res.checkIn), 'MMM d, yyyy')}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Room</p>
                        <p className="font-semibold text-white text-xs sm:text-sm mt-0.5 truncate">
                          {room?.room?.number ? formatRoomNumber(room.room.number) : 'TBA'}
                          {room?.roomType?.name && (
                            <span className="font-normal text-slate-400 text-xs ml-1">({room.roomType.name})</span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="mt-auto pt-3 border-t border-white/[0.06] flex flex-wrap justify-between items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FrontDeskStatusBadge status={res.status} />
                        {arrivalOverdue && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 border border-rose-400/25 text-rose-300">
                            Overdue
                          </span>
                        )}
                        {(() => {
                          const isDesktopMode = typeof window !== 'undefined' && !!(window as { chrome?: { webview?: unknown } }).chrome?.webview;
                          if (!isDesktopMode) return null;

                          const isDirty = (res as Reservation & { isDirty?: boolean }).isDirty;
                          const outboxEvent = outboxData?.data?.find((e: { EntityId?: string; Status?: string }) => e.EntityId === res.id && e.Status !== 'SYNCED');

                          if (outboxEvent?.Status === 'CONFLICT') {
                            return (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 border border-rose-400/25 text-rose-300 flex items-center gap-1" title="Sync Conflict">
                                ⚠ Conflict
                              </span>
                            );
                          }

                          if (isDirty || outboxEvent) {
                            return (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center gap-1" title="Pending Sync">
                                ↑ Pending Sync
                              </span>
                            );
                          }

                          return (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.05] border border-white/[0.08] text-slate-400 flex items-center gap-1" title="Served from local SQLite cache">
                              ☁ Cached
                            </span>
                          );
                        })()}
                      </div>

                      {isUnpaid ? (
                        <span className="text-rose-300 font-bold text-xs bg-rose-500/15 border border-rose-400/25 px-2.5 py-1 rounded-full tabular-nums">
                          {formatCurrency(balance)} Due
                        </span>
                      ) : (
                        <span className="text-emerald-300 font-bold text-xs bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-1 rounded-full inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Paid
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function isArrivalOverdue(reservation: any) {
  if (!reservation.checkIn) return false;
  const checkIn = new Date(reservation.checkIn);
  if (Number.isNaN(checkIn.getTime())) return false;
  const cutoff = new Date(checkIn);
  cutoff.setDate(cutoff.getDate() + 1);
  cutoff.setHours(2, 0, 0, 0);
  return Date.now() >= cutoff.getTime();
}
