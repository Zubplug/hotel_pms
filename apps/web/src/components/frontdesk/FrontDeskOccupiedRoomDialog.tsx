'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  BedDouble,
  CalendarClock,
  CreditCard,
  ExternalLink,
  FileText,
  Key,
  Loader2,
  LogOut,
  RefreshCw,
  User,
} from 'lucide-react';
import { format } from 'date-fns';
import { formatRoomNumber } from '@/lib/format-room';
import { useProperty } from '@/components/PropertyProvider';
import { FrontDeskExtendStayDialog } from './FrontDeskExtendStayDialog';
import { FrontDeskQuickCheckoutDialog } from './FrontDeskQuickCheckoutDialog';
import { FolioDetailView } from '@/components/finance/FolioDetailView';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  FRONTDESK_DIALOG_CLASS,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';
import { useGuestAccessMode } from './useGuestAccessMode';

interface FrontDeskOccupiedRoomDialogProps {
  room: { id: string; number: string; status: string } | null;
  isOpen: boolean;
  onClose: () => void;
  /** When true: shows read-only folio inspector only (Night Audit) */
  isAuditorMode?: boolean;
}

export function FrontDeskOccupiedRoomDialog({
  room,
  isOpen,
  onClose,
  isAuditorMode = false,
}: FrontDeskOccupiedRoomDialogProps) {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const { isManualKeyMode } = useGuestAccessMode(propertyId);

  const [showExtendStay, setShowExtendStay] = useState(false);
  const [showCheckOut, setShowCheckOut] = useState(false);
  const [showFolio, setShowFolio] = useState(false);

  const { data: resData, isLoading, isError, refetch } = useQuery({
    queryKey: ['active-reservation', room?.id],
    queryFn: async () => {
      const res = await provider.rooms.getActiveReservation(room!.id);
      if (res?.error) {
        throw new Error(res.error.message || res.error || 'Failed to fetch active reservation');
      }
      return res.data;
    },
    enabled: !!room?.id && isOpen && ['OCCUPIED', 'RESERVED'].includes(room.status),
  });

  if (!room || !['OCCUPIED', 'RESERVED'].includes(room.status)) return null;
  const isReserved = room.status === 'RESERVED';
  const isCheckedIn = resData?.reservationStatus === 'CHECKED_IN' || room.status === 'OCCUPIED';

  const handleViewReservation = (reservationId: string) => {
    onClose();
    router.push(`/frontdesk/reservations/detail?id=${reservationId}`);
  };

  return (
    <>
      <Dialog
        open={isOpen && !showFolio}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className={cn(FRONTDESK_DIALOG_CLASS, 'flex max-h-[90vh] flex-col sm:max-w-[470px]')}
        >
          <FrontDeskModalHeader
            icon={<BedDouble className="h-5 w-5" />}
            eyebrow={isAuditorMode ? 'Room · Read-Only' : isReserved ? 'Reserved Room · Reservation Inspector' : 'In-House Room Command'}
            title={`Room ${formatRoomNumber(room.number)}`}
            subtitle={
              isAuditorMode
                ? 'Read-only guest occupancy & folio summary'
                : isReserved
                  ? 'Reservation profile and assigned-room details'
                  : 'Live stay profile, key status & rapid checkout controls'
            }
            tone="cyan"
            badge={
              <span className="rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-200">
                {isReserved ? 'Reserved' : 'Occupied'}
              </span>
            }
            onClose={onClose}
          />

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-14">
                <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
                <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Loading occupancy record…
                </p>
              </div>
            ) : isError || !resData ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/20 bg-rose-500/10 text-rose-300">
                  <User className="h-7 w-7" />
                </div>
                <h3 className="text-sm font-bold text-white">Occupancy record unavailable</h3>
                <p className="mt-1.5 max-w-[240px] text-xs leading-relaxed text-slate-400">
                  This room is assigned to a reservation, but no active reservation record responded.
                </p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reconcile / Refresh
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Guest Identity Card */}
                <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white shadow-lg">
                    {resData.guest.firstName[0]}
                    {resData.guest.lastName[0]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-white">
                      {resData.guest.firstName} {resData.guest.lastName}
                      {resData.guest.isVip && (
                        <span className="ml-2 rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
                          VIP
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-400">
                      {resData.guest.email || resData.guest.phone || 'No contact recorded'}
                    </p>
                  </div>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['Check-in', resData.checkIn],
                    ['Check-out', resData.checkOut],
                  ].map(([lbl, d]) => (
                    <div
                      key={String(lbl)}
                      className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3.5 text-center"
                    >
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        {String(lbl)}
                      </p>
                      <p className="mt-1 text-xs font-bold text-white">
                        {format(new Date(String(d)), 'MMM do, yyyy')}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Folio Balance */}
                <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-slate-300">
                      <CreditCard className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-semibold text-slate-300">Folio Balance</span>
                  </div>
                  <span
                    className={cn(
                      'text-lg font-black tabular-nums',
                      resData.folioBalance > 0 ? 'text-rose-300' : 'text-emerald-300'
                    )}
                  >
                    {new Intl.NumberFormat('en-NG', {
                      style: 'currency',
                      currency: resData.currency || 'NGN',
                      maximumFractionDigits: 0,
                    }).format(resData.folioBalance)}
                  </span>
                </div>

                {/* Active Keycard Badge */}
                {resData.lockCredentials?.length > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.08] px-4 py-3 text-xs font-semibold text-emerald-300">
                    <Key className="h-4 w-4 shrink-0" />
                    <span>Active Keycard Encoded</span>
                  </div>
                )}
                {isManualKeyMode && (
                  <div className="flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/[0.08] px-4 py-3 text-xs font-semibold text-sky-300">
                    <Key className="h-4 w-4 shrink-0" />
                    <span>Manual physical key property</span>
                  </div>
                )}

                {/* Operational or Audit Actions */}
                {isAuditorMode || !isCheckedIn ? (
                  resData.folioId && (
                    <button
                      type="button"
                      onClick={() => setShowFolio(true)}
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E5C17B]/35 bg-[#E5C17B]/12 text-xs font-bold text-[#F6DFB0] transition hover:bg-[#E5C17B]/20 hover:text-[#F8F6F0]"
                    >
                      <FileText className="h-4 w-4" />
                      {isReserved ? 'View Reservation Folio' : 'View Folio'}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )
                ) : (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowExtendStay(true)}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E5C17B] bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8]"
                    >
                      <CalendarClock className="h-4 w-4" />
                      Extend Stay
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCheckOut(true)}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-600 px-4 text-xs font-bold text-white shadow-[0_8px_20px_rgba(16,185,129,0.25)] transition hover:bg-emerald-500"
                    >
                      <LogOut className="h-4 w-4" />
                      Checkout
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {!isAuditorMode && resData && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0a101d] px-6 py-3.5">
              {resData.folioId ? (
                <button
                  type="button"
                  onClick={() => setShowFolio(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] hover:text-white"
                >
                  <FileText className="h-3.5 w-3.5 text-[#E5C17B]" />
                  Inspect Folio
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => handleViewReservation(resData.reservationId)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-4 text-xs font-semibold text-[#F6DFB0] transition hover:bg-[#E5C17B]/20 hover:text-[#F8F6F0]"
              >
                Full Reservation
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dark Folio Detail Modal */}
      {resData?.folioId && (
        <Dialog open={showFolio} onOpenChange={setShowFolio}>
          <DialogContent
            className="!h-[94vh] !w-[calc(100vw-2rem)] !max-w-[1400px] overflow-hidden border-white/[0.08] p-0 shadow-2xl"
            style={{ background: '#07090f', borderRadius: '24px' }}
          >
            <DialogHeader className="sr-only">
              <DialogTitle>Guest folio</DialogTitle>
              <DialogDescription>Guest folio detail</DialogDescription>
            </DialogHeader>
            <div className="h-full overflow-y-auto">
              <FolioDetailView
                folioId={resData.folioId}
                onBack={() => setShowFolio(false)}
                readOnly={isAuditorMode}
                darkMode
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {!isAuditorMode && resData && isCheckedIn && (
        <>
          <FrontDeskExtendStayDialog
            open={showExtendStay}
            onOpenChange={setShowExtendStay}
            reservation={{
              id: resData.reservationId,
              checkOut: resData.checkOut,
              reservationRooms: [{ room: { number: resData.room.number } }],
            }}
          />
          <FrontDeskQuickCheckoutDialog
            open={showCheckOut}
            onOpenChange={(open) => {
              setShowCheckOut(open);
              if (!open) onClose();
            }}
            propertyId={propertyId}
            initialReservation={{
              id: resData.reservationId,
              primaryGuest: resData.guest,
              reservationRooms: [{ room: { number: resData.room.number } }],
              folios: [{ balance: resData.folioBalance, currency: resData.currency }],
            }}
          />
        </>
      )}
    </>
  );
}
