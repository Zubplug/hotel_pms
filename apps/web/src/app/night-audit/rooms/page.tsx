'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import {
  AlertTriangle, ShieldCheck, DoorOpen, Users, LogOut,
  CheckCircle2, ChevronRight, FileText, Loader2, BedDouble, ArrowLeft, LockKeyhole,
} from 'lucide-react';
import { format } from 'date-fns';
import { getRoomAndGuestControl } from '@/lib/night-audit-actions';
import { cn, formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { FrontDeskOccupiedRoomDialog } from '@/components/frontdesk/FrontDeskOccupiedRoomDialog';
import { formatRoomNumber } from '@/lib/format-room';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FolioDetailView } from '@/components/finance/FolioDetailView';

const ReservationDetailModalContent = ({
  reservationId,
  onClose,
}: {
  reservationId: string;
  onClose: () => void;
}) => {
  const { provider } = useLodgeCoreProvider();
  const { data: res, isLoading } = useQuery({
    queryKey: ['reservation', reservationId],
    queryFn: () => provider.reservations.get(reservationId),
    enabled: !!reservationId,
  });
  if (isLoading) return (
    <div className="flex items-center justify-center bg-white p-12">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
    </div>
  );
  if (!res) return <div className="bg-white p-8 text-center text-sm text-rose-700">Failed to load reservation details.</div>;
  const reservation = res.data || res;
  const linkedFolioId = reservation?.folio?.id || reservation?.folios?.[0]?.id;
  if (linkedFolioId) {
    return (
      <FolioDetailView
        folioId={linkedFolioId}
        onBack={onClose}
        readOnly={true}
      />
    );
  }
  const guest = reservation?.primaryGuest;
  const guestName = [guest?.firstName, guest?.lastName].filter(Boolean).join(' ') || 'Guest account';
  const resRoom = reservation?.reservationRooms?.[0];
  const roomNumber = resRoom?.room?.number ? formatRoomNumber(resRoom.room.number) : 'Unassigned';
  return (
    <div className="w-full space-y-5 bg-[#f6f7f9] p-6 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
          <LockKeyhole className="h-3.5 w-3.5 text-slate-400" /> Read-only audit view
        </span>
      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">Reservation Record</p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">{guestName}</h2>
        <p className="mt-1.5 text-sm text-slate-500">
          Conf #{reservation?.confirmationNumber || reservation?.id?.slice(0, 8).toUpperCase() || 'N/A'}
          <span className="mx-1.5 text-slate-300">·</span>
          Room {roomNumber}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-semibold text-indigo-700">{String(reservation?.status || 'UNKNOWN').replace(/_/g, ' ')}</span>
        </p>
      </section>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Check-In', value: resRoom?.checkIn ? format(new Date(resRoom.checkIn), 'dd MMM yyyy') : 'N/A' },
          { label: 'Check-Out', value: resRoom?.checkOut ? format(new Date(resRoom.checkOut), 'dd MMM yyyy') : 'N/A' },
          { label: 'Phone', value: guest?.phone || 'Not provided' },
          { label: 'Email', value: guest?.email || 'Not provided' },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{item.label}</p>
            <p className="mt-1 truncate text-sm font-semibold text-slate-900">{item.value}</p>
          </div>
        ))}
      </div>
      <p className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-xs text-slate-600">
        No guest folio has been initialized for this reservation yet. Operational updates remain with Front Desk.
      </p>
    </div>
  );
};

const ROOM_STATUS_STYLE: Record<string, { cls: string; dot: string; label: string }> = {
  OCCUPIED:     { cls: 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:border-indigo-300', dot: '#4f46e5', label: 'Occupied' },
  AVAILABLE:    { cls: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300', dot: '#059669', label: 'Available' },
  DIRTY:        { cls: 'border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-300', dot: '#d97706', label: 'Dirty' },
  OUT_OF_ORDER: { cls: 'border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-300', dot: '#e11d48', label: 'Out of Order' },
  MAINTENANCE:  { cls: 'border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-300', dot: '#e11d48', label: 'Maintenance' },
};
const getRoomStyle = (status: string) =>
  ROOM_STATUS_STYLE[status] ?? { cls: 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300', dot: '#64748b', label: status };

type TabFilter = 'ALL' | 'PENDING' | 'FINANCIAL' | 'STATUS';
type DecimalLike = number | string | { toString(): string };

interface RoomTileItem {
  id: string;
  number: string;
  status: string;
  roomType?: { name?: string };
}

interface FolioRef { id: string; balance?: DecimalLike; }

interface ReservationControlItem {
  id: string;
  primaryGuest: { firstName?: string; lastName?: string };
  reservationRooms: Array<{ room?: { number?: string } }>;
  folios: FolioRef[];
  corporateAccount?: { creditLimit?: DecimalLike } | null;
}

interface UnbalancedFolioItem { reason: string; reservation: ReservationControlItem; }
interface RoomMismatchItem { reason: string; room: RoomTileItem; }
interface AssignmentIntegrityItem { reason: string; room?: RoomTileItem | null; reservations: Array<{ id: string }>; }

interface RoomGuestControlPayload {
  businessDate: string | Date;
  pendingArrivals: ReservationControlItem[];
  pendingDepartures: ReservationControlItem[];
  noShows: ReservationControlItem[];
  unassignedArrivals: ReservationControlItem[];
  inHouseGuestCount: number;
  inHouseReservationCount: number;
  missingRoomCharges: ReservationControlItem[];
  folioBalanceExceptions: ReservationControlItem[];
  creditLimitExceptions: ReservationControlItem[];
  roomStatusMismatches: RoomMismatchItem[];
  assignmentIntegrity: AssignmentIntegrityItem[];
  unbalancedFolios: UnbalancedFolioItem[];
  currency: string;
}

interface AuditExceptionRow {
  type: string;
  critical: boolean;
  guest: string;
  details: string;
  actionLabel: string;
  onAction: () => void;
}

export default function NightAuditRoomsControlPage() {
  const { propertyId } = useProperty();
  const [activeTab, setActiveTab] = useState<TabFilter>('ALL');
  const { provider } = useLodgeCoreProvider();
  const [selectedRoom, setSelectedRoom] = useState<RoomTileItem | null>(null);
  const [viewingFolioId, setViewingFolioId] = useState<string | null>(null);
  const [viewingReservationId, setViewingReservationId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['night-audit', 'rooms-control', propertyId],
    queryFn: () => getRoomAndGuestControl(propertyId),
    enabled: !!propertyId,
    refetchInterval: 60000,
  });

  const { data: allRoomsData } = useQuery({
    queryKey: ['frontdesk', 'rooms', propertyId],
    queryFn: async () => {
      const result = await provider.rooms.list(propertyId, { filter: 'ALL' });
      const rooms = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
      return { success: true, data: rooms };
    },
    enabled: !!propertyId,
  });

  if (isLoading) return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9]">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-full bg-[#f6f7f9] px-5 pb-12 pt-8">
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        Failed to load room control data. Please try again.
      </div>
    </div>
  );

  const {
    businessDate, pendingArrivals, pendingDepartures, noShows,
    unassignedArrivals, inHouseGuestCount, inHouseReservationCount,
    missingRoomCharges, folioBalanceExceptions, creditLimitExceptions,
    roomStatusMismatches, assignmentIntegrity, unbalancedFolios, currency,
  } = data as unknown as RoomGuestControlPayload;

  const exceptionCount =
    pendingDepartures.length + missingRoomCharges.length +
    folioBalanceExceptions.length + roomStatusMismatches.length +
    unassignedArrivals.length + creditLimitExceptions.length +
    assignmentIntegrity.length + unbalancedFolios.length + noShows.length;

  const totalChecks = inHouseReservationCount + exceptionCount;
  const percentClear = totalChecks > 0 ? Math.round(((totalChecks - exceptionCount) / totalChecks) * 100) : 100;

  const exceptionsList: AuditExceptionRow[] = [];

  if (activeTab === 'ALL' || activeTab === 'PENDING') {
    pendingDepartures.forEach((r) => exceptionsList.push({
      type: 'Pending Departure', critical: true,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: `Room ${r.reservationRooms[0]?.room?.number || 'Unassigned'} · Departs Today`,
      actionLabel: 'View Folio', onAction: () => { if (r.folios[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
    unassignedArrivals.forEach((r) => exceptionsList.push({
      type: 'Unassigned Arrival', critical: false,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: 'Arriving Today · Unassigned in Front Desk',
      actionLabel: 'View Folio', onAction: () => { if (r.folios?.[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
    noShows.forEach((r) => exceptionsList.push({
      type: 'No-Show', critical: false,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: 'Expected arrival was not checked in',
      actionLabel: 'View Folio', onAction: () => { if (r.folios?.[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
  }

  if (activeTab === 'ALL' || activeTab === 'FINANCIAL') {
    missingRoomCharges.forEach((r) => exceptionsList.push({
      type: 'Unposted Room Charge', critical: true,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: `Missing charge for ${format(new Date(businessDate), 'dd MMM')}`,
      actionLabel: r.folios[0] ? 'View Folio' : 'View Details',
      onAction: () => { if (r.folios[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
    folioBalanceExceptions.forEach((r) => exceptionsList.push({
      type: 'Departure Balance', critical: true,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: `Outstanding balance: ${formatCurrency(Number(r.folios[0]?.balance || 0), currency)}`,
      actionLabel: 'View Folio', onAction: () => { if (r.folios[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
    creditLimitExceptions.forEach((r) => exceptionsList.push({
      type: 'Credit Limit Breach', critical: false,
      guest: `${r.primaryGuest.firstName || ''} ${r.primaryGuest.lastName || ''}`.trim(),
      details: `Balance ${formatCurrency(Number(r.folios[0]?.balance || 0), currency)} exceeds limit ${formatCurrency(Number(r.corporateAccount?.creditLimit || 0), currency)}`,
      actionLabel: 'View Folio', onAction: () => { if (r.folios[0]?.id) setViewingFolioId(r.folios[0].id); else setViewingReservationId(r.id); },
    }));
    unbalancedFolios.forEach((e) => exceptionsList.push({
      type: 'Unsettled Folio', critical: true,
      guest: `${e.reservation.primaryGuest.firstName || ''} ${e.reservation.primaryGuest.lastName || ''}`.trim(),
      details: e.reason,
      actionLabel: 'View Folio', onAction: () => { if (e.reservation.folios[0]?.id) setViewingFolioId(e.reservation.folios[0].id); else setViewingReservationId(e.reservation.id); },
    }));
  }

  if (activeTab === 'ALL' || activeTab === 'STATUS') {
    roomStatusMismatches.forEach((e) => exceptionsList.push({
      type: 'Room Status Mismatch', critical: false,
      guest: `Room ${e.room.number}`,
      details: e.reason,
      actionLabel: 'View Room', onAction: () => setSelectedRoom(e.room),
    }));
    assignmentIntegrity.forEach((e) => exceptionsList.push({
      type: 'Assignment Integrity', critical: false,
      guest: e.room ? `Room ${e.room.number}` : 'Guest without room',
      details: e.reason,
      actionLabel: 'View Details', onAction: () => { if (e.reservations[0]?.id) setViewingReservationId(e.reservations[0].id); },
    }));
  }

  const rawData = allRoomsData as { data?: RoomTileItem[] } | RoomTileItem[] | undefined;
  const rooms: RoomTileItem[] = Array.isArray(rawData) ? rawData : (rawData?.data ?? []);

  const TABS: Array<{ id: TabFilter; label: string }> = [
    { id: 'ALL', label: 'All Exceptions' },
    { id: 'PENDING', label: 'Pending Actions' },
    { id: 'FINANCIAL', label: 'Financial' },
    { id: 'STATUS', label: 'Status' },
  ];

  const SUMMARY_STATS = [
    { label: 'In-House Guests', value: inHouseGuestCount, icon: Users, iconCls: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
    { label: 'Arrivals Pending', value: pendingArrivals.length, icon: DoorOpen, iconCls: 'border-sky-200 bg-sky-50 text-sky-600' },
    { label: 'Departures Pending', value: pendingDepartures.length, icon: LogOut, iconCls: 'border-amber-200 bg-amber-50 text-amber-600' },
    { label: 'Unposted Room Charges', value: missingRoomCharges.length, icon: FileText, iconCls: missingRoomCharges.length > 0 ? 'border-rose-200 bg-rose-50 text-rose-600' : 'border-slate-200 bg-slate-50 text-slate-500' },
    { label: 'No-Shows', value: noShows.length, icon: AlertTriangle, iconCls: noShows.length > 0 ? 'border-amber-200 bg-amber-50 text-amber-600' : 'border-slate-200 bg-slate-50 text-slate-500' },
  ];

  const CRITICAL_CHECKS = [
    { label: 'Pending Departures', count: pendingDepartures.length },
    { label: 'Unposted Room Charges', count: missingRoomCharges.length },
    { label: 'Folio Balance Exceptions', count: folioBalanceExceptions.length },
    { label: 'Unsettled Folios', count: unbalancedFolios.length },
  ];
  const WARNING_CHECKS = [
    { label: 'Room Status Mismatches', count: roomStatusMismatches.length },
    { label: 'Unassigned Arrivals', count: unassignedArrivals.length },
    { label: 'No-Shows', count: noShows.length },
    { label: 'Credit Limit Breaches', count: creditLimitExceptions.length },
    { label: 'Assignment Integrity', count: assignmentIntegrity.length },
  ];

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Night Audit · Controls</p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-600">
                <BedDouble className="h-5 w-5" />
              </span>
              Room &amp; Guest Control
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Business Date: <span className="font-mono font-semibold text-slate-900">{format(new Date(businessDate), 'dd MMM yyyy')}</span>
            </p>
          </div>

          <div className={cn('rounded-2xl border px-5 py-3 text-left lg:text-right', exceptionCount > 0 ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50')}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Audit Status</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', exceptionCount > 0 ? 'text-rose-700' : 'text-emerald-700')}>
              {exceptionCount} <span className="text-sm font-semibold">exception{exceptionCount !== 1 ? 's' : ''}</span>
            </p>
            <p className={cn('text-xs font-semibold', percentClear === 100 ? 'text-emerald-700' : 'text-amber-800')}>{percentClear}% clear</p>
          </div>
        </header>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {SUMMARY_STATS.map(({ label, value, icon: Icon, iconCls }) => (
            <div key={label} className="flex items-center justify-between rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
                <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">{value}</p>
              </div>
              <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', iconCls)}>
                <Icon className="h-5 w-5" />
              </span>
            </div>
          ))}
        </div>

        <div className="grid gap-5 xl:grid-cols-[290px_1fr]">
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
              <p className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-rose-700">Critical Exceptions</p>
              <div className="space-y-2">
                {CRITICAL_CHECKS.map(({ label, count }) => count > 0 ? (
                  <div key={label} className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                      <span className="text-xs font-medium text-rose-900">{label}</span>
                    </div>
                    <span className="rounded-full border border-rose-200 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700">{count}</span>
                  </div>
                ) : null)}
                {CRITICAL_CHECKS.every((c) => c.count === 0) && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-medium text-emerald-800">No critical exceptions</span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
              <p className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-amber-800">Warnings</p>
              <div className="space-y-2">
                {WARNING_CHECKS.map(({ label, count }) => count > 0 ? (
                  <div key={label} className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      <span className="text-xs font-medium text-amber-900">{label}</span>
                    </div>
                    <span className="rounded-full border border-amber-200 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800">{count}</span>
                  </div>
                ) : null)}
                {WARNING_CHECKS.every((c) => c.count === 0) && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-medium text-emerald-800">No warnings</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            <div className="flex flex-wrap items-center border-b border-slate-200 bg-slate-50/50 px-2">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'relative px-4 py-3.5 text-xs font-semibold transition-colors',
                    activeTab === tab.id ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  {tab.label}
                  {activeTab === tab.id && <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-slate-900" />}
                </button>
              ))}
            </div>

            <div className="max-h-[560px] overflow-y-auto p-4">
              {exceptionsList.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900">Everything looks good</h4>
                  <p className="mt-1 text-xs text-slate-500">No exceptions found in this category.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {exceptionsList.map((exc, i) => (
                    <div
                      key={i}
                      className={cn(
                        'flex items-center justify-between gap-3 rounded-xl border border-l-4 p-4',
                        exc.critical ? 'border-rose-200 border-l-rose-500 bg-rose-50/30' : 'border-slate-200 border-l-amber-500 bg-white',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <span className={cn(
                          'mb-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                          exc.critical ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800',
                        )}>
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {exc.type}
                        </span>
                        <p className="text-sm font-semibold text-slate-900">{exc.guest}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{exc.details}</p>
                      </div>
                      {exc.onAction && (
                        <button
                          type="button"
                          onClick={exc.onAction}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
                        >
                          {exc.actionLabel}
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
          <div className="border-b border-slate-200/80 bg-slate-50/50 px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BedDouble className="h-4 w-4 text-sky-600" />
              Full Property View
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">Click any room tile to inspect occupancy details</p>
          </div>

          <div className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-4">
              {Object.entries(ROOM_STATUS_STYLE).map(([status, style]) => (
                <div key={status} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: style.dot }} />
                  <span className="text-xs font-medium text-slate-600">{style.label}</span>
                </div>
              ))}
            </div>

            {rooms.length === 0 ? (
              <p className="text-sm text-slate-500">No rooms configured for this property.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12">
                {rooms
                  .slice()
                  .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
                  .map((room) => {
                    const style = getRoomStyle(room.status);
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => setSelectedRoom(room)}
                        className={cn('flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition-all hover:shadow-sm', style.cls)}
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.dot }} />
                        <span className="font-mono text-sm font-bold leading-none">{formatRoomNumber(room.number)}</span>
                        <span className="text-[8.5px] font-semibold uppercase tracking-wide opacity-75">
                          {room.status.replace(/_/g, ' ')}
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>

      <FrontDeskOccupiedRoomDialog
        room={selectedRoom}
        isOpen={!!selectedRoom && selectedRoom.status === 'OCCUPIED'}
        onClose={() => setSelectedRoom(null)}
        isAuditorMode={true}
      />

      <Dialog open={!!selectedRoom && selectedRoom.status !== 'OCCUPIED'} onOpenChange={(open) => !open && setSelectedRoom(null)}>
        <DialogContent className="rounded-2xl border-slate-200 bg-white text-slate-900 shadow-2xl sm:max-w-[440px]">
          {selectedRoom && (
            <>
              <DialogHeader>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-700">Read-Only Room Inspection</p>
                <DialogTitle className="text-xl font-semibold text-slate-900">
                  Room {formatRoomNumber(selectedRoom.number)}
                </DialogTitle>
                <DialogDescription className="text-slate-500">
                  Housekeeping and operational status updates are handled from Front Desk &amp; Housekeeping.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Current Status</p>
                  <p className="mt-1 font-semibold text-slate-900">{String(selectedRoom.status || 'UNKNOWN').replace(/_/g, ' ')}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Room Category</p>
                  <p className="mt-1 font-semibold text-slate-900">{selectedRoom.roomType?.name || 'Standard'}</p>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewingFolioId} onOpenChange={(open) => !open && setViewingFolioId(null)}>
        <DialogContent className="h-[90dvh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-[1400px]">
          <DialogHeader className="sr-only">
            <DialogTitle>Guest Folio</DialogTitle>
            <DialogDescription>Read-only guest folio inspection</DialogDescription>
          </DialogHeader>
          {viewingFolioId && (
            <FolioDetailView folioId={viewingFolioId} onBack={() => setViewingFolioId(null)} readOnly={true} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewingReservationId} onOpenChange={(open) => !open && setViewingReservationId(null)}>
        <DialogContent className="h-[90dvh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-[1400px]">
          <DialogHeader className="sr-only">
            <DialogTitle>Guest Folio &amp; Reservation</DialogTitle>
            <DialogDescription>Read-only audit view</DialogDescription>
          </DialogHeader>
          {viewingReservationId && (
            <ReservationDetailModalContent reservationId={viewingReservationId} onClose={() => setViewingReservationId(null)} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
